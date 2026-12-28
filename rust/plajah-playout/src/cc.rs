//! Captions inside the picture, the way American television carries them (CEA-608, channel CC1): every TV, set-top box
//! and platform finds them there. They come from the subtitle file beside the film (.srt or .vtt).
use std::collections::BTreeMap;

#[derive(Clone, Debug, PartialEq)] pub struct Cue { pub from: f64, pub to: f64, pub text: String }
fn clock(s: &str) -> Option<f64> { let p: Vec<&str> = s.trim().split(':').collect(); if p.len() < 2 || p.len() > 3 { return None; } let mut t = 0.0; for x in p { t = t * 60.0 + x.replace(',', ".").parse::<f64>().ok()?; } (t.is_finite() && t >= 0.0).then_some(t) }
/// Reads both kinds of file. Anything it cannot make sense of is left out, never shown as rubbish.
pub fn read(s: &str) -> Vec<Cue> {
    let s = s.trim_start_matches('\u{feff}').replace("\r\n", "\n").replace('\r', "\n"); let mut v = vec![]; let l: Vec<&str> = s.lines().collect(); let mut i = 0;
    while i < l.len() {
        let Some((a, b)) = l[i].split_once("-->") else { i += 1; continue }; i += 1; let (Some(from), Some(to)) = (clock(a), b.split_whitespace().next().and_then(clock)) else { continue };
        let mut t: Vec<String> = vec![]; while i < l.len() && !l[i].trim().is_empty() { t.push(clean(l[i])); i += 1; } t.retain(|x| !x.is_empty()); if !t.is_empty() && to > from { v.push(Cue { from, to, text: t.join("\n") }); }
    }
    v.sort_by(|a: &Cue, b| a.from.total_cmp(&b.from)); v
}
/// Without the marks for italics, colours and positions.
fn clean(s: &str) -> String { let mut o = String::new(); let mut inside = None; for c in s.chars() { match (inside, c) { (None, '<') => inside = Some('>'), (None, '{') => inside = Some('}'), (Some(e), c) if c == e => inside = None, (Some(_), _) => {} (None, c) => o.push(c) } } o.replace("&amp;", "&").replace("&lt;", "<").replace("&gt;", ">").replace("&nbsp;", " ").trim().to_string() }

/// One letter: an ordinary byte, or a pair of its own. Letters 608 has no shape for lose their accent.
enum Glyph { One(u8), Two(u8, u8) }
fn glyph(c: char) -> Option<Glyph> {
    use Glyph::*; Some(match c {
        'á' => One(0x2A), 'é' => One(0x5C), 'í' => One(0x5E), 'ó' => One(0x5F), 'ú' => One(0x60), 'ç' => One(0x7B), '÷' => One(0x7C), 'Ñ' => One(0x7D), 'ñ' => One(0x7E),
        '®' => Two(0x11, 0x30), '°' => Two(0x11, 0x31), '½' => Two(0x11, 0x32), '¿' => Two(0x11, 0x33), '™' => Two(0x11, 0x34), '¢' => Two(0x11, 0x35), '£' => Two(0x11, 0x36), '♪' | '♫' => Two(0x11, 0x37), 'à' => Two(0x11, 0x38), 'è' => Two(0x11, 0x3A), 'â' => Two(0x11, 0x3B), 'ê' => Two(0x11, 0x3C), 'î' => Two(0x11, 0x3D), 'ô' => Two(0x11, 0x3E), 'û' => Two(0x11, 0x3F),
        '‘' | '’' | '`' | '´' => One(b'\''), '“' | '”' | '«' | '»' => One(b'"'), '–' | '—' | '‐' | '‑' | '−' | '_' | '~' => One(b'-'), '[' | '{' => One(b'('), ']' | '}' => One(b')'), '|' | '\\' | '^' => One(b'/'), '*' => One(b'x'), '\u{a0}' | '\t' => One(b' '),
        'Á' | 'À' | 'Â' | 'Ä' | 'Ã' | 'Å' => One(b'A'), 'É' | 'È' | 'Ê' | 'Ë' => One(b'E'), 'Í' | 'Ì' | 'Î' | 'Ï' => One(b'I'), 'Ó' | 'Ò' | 'Ô' | 'Ö' | 'Õ' | 'Ø' => One(b'O'), 'Ú' | 'Ù' | 'Û' | 'Ü' => One(b'U'), 'Ç' => One(b'C'), 'ä' | 'ã' | 'å' => One(b'a'), 'ë' => One(b'e'), 'ï' | 'ì' => One(b'i'), 'ö' | 'õ' | 'ø' | 'ò' => One(b'o'), 'ü' | 'ù' => One(b'u'), 'ß' => One(b's'), '¡' => One(b'!'),
        ' '..='}' => One(c as u8), _ => return None,
    })
}
/// At most four lines of 32, broken between words.
fn lines(t: &str) -> Vec<String> {
    let own: Vec<&str> = t.lines().collect(); if own.len() <= 4 && own.iter().all(|l| l.chars().count() <= 32) { return own.iter().map(|s| s.to_string()).collect(); }
    let mut v: Vec<String> = vec![]; for w in t.split_whitespace() { let mut w = w.to_string(); loop { let n = w.chars().count(); match v.last_mut() { Some(l) if l.chars().count() + 1 + n <= 32 => { l.push(' '); l.push_str(&w); break; } _ if n <= 32 => { v.push(w); break; } _ => { let cut: String = w.chars().take(32).collect(); w = w.chars().skip(32).collect(); v.push(cut); } } } } v
}
type Pair = [u8; 2];
const LOAD: Pair = [0x14, 0x20]; const WIPE: Pair = [0x14, 0x2E]; const SHOW: Pair = [0x14, 0x2F]; const CLEAR: Pair = [0x14, 0x2C]; pub const NOTHING: Pair = [0, 0];
/// Commands are said twice, so one lost picture does not lose the caption. Letters once.
fn words(l: &[String]) -> Vec<Vec<Pair>> {
    const ROW: [[u8; 2]; 4] = [[0x13, 0x40], [0x13, 0x60], [0x14, 0x40], [0x14, 0x60]]; // rows 12 to 15, the bottom of the picture
    let mut v = vec![vec![LOAD; 2], vec![WIPE; 2]];
    for (i, t) in l.iter().enumerate() {
        let n = t.chars().count().min(32); let col = (32 - n) / 2; let r = ROW[4 - l.len() + i]; v.push(vec![[r[0], r[1] | 0x10 | ((col / 4) as u8) << 1]; 2]); if col % 4 > 0 { v.push(vec![[0x17, 0x20 | (col % 4) as u8]; 2]); }
        let mut half = None; for g in t.chars().take(32).filter_map(glyph) { match (g, half) { (Glyph::One(b), Some(a)) => { v.push(vec![[a, b]]); half = None; } (Glyph::One(b), None) => half = Some(b), (Glyph::Two(a, b), h) => { if let Some(h) = h { v.push(vec![[h, 0]]); half = None; } v.push(vec![[a, b]; 2]); } } } if let Some(h) = half { v.push(vec![[h, 0]]); }
    } v
}
/// What to send with each picture, by the picture's number in the film (`rate` of them a second). A caption is sent
/// beforehand, out of sight, and appears on the picture it belongs to.
pub fn lay(cues: &[Cue], rate: f64) -> BTreeMap<i64, Pair> {
    let at = |t: f64| (t * rate).round() as i64; let mut out = BTreeMap::new(); let mut free = 0i64; let mut gone: Option<i64> = None; // when the caption on screen has to go
    for (k, c) in cues.iter().enumerate() {
        let mut all = lines(&c.text); let next = cues.get(k + 1).map_or(f64::MAX, |n| n.from); let long = all.len().div_ceil(4);
        // Too much for one screen: one after another, sharing the time.
        for part in 0..long {
            let l: Vec<String> = all.drain(..all.len().min(4)).collect(); let share = (c.to - c.from) / long as f64; let show = at(c.from + share * part as f64); let w = words(&l); let n: i64 = w.iter().map(|x| x.len() as i64).sum();
            // This way of carrying captions fits about 60 letters a second. Faster than that, one is left out rather than all of them late.
            if free + n - show > (rate * 2.0) as i64 { continue; }
            let mut i = (show - n).max(free); if let Some(g) = gone { if g < i { let g = g.max(free); out.insert(g, CLEAR); out.insert(g + 1, CLEAR); free = g + 2; gone = None; i = i.max(free); } }
            for x in w { if let Some(g) = gone { if i >= g { out.insert(i, CLEAR); out.insert(i + 1, CLEAR); i += 2; gone = None; } } for p in x { out.insert(i, p); i += 1; } }
            let i = i.max(show); out.insert(i, SHOW); out.insert(i + 1, SHOW); free = i + 2; let end = at(c.from + share * (part + 1) as f64); gone = if part + 1 < long || next - c.to < 0.1 { None } else { Some(end.max(free)) };
        }
    }
    if let Some(g) = gone { out.insert(g, CLEAR); out.insert(g + 1, CLEAR); } out
}
/// The captions that go with each picture of the feed. Both encoders work out the same ones.
#[derive(Default)] pub struct Titles { key: String, map: BTreeMap<i64, Pair>, first: i64, at: i64, had: bool }
impl Titles {
    /// The subtitle file of a film: the one it names, or one beside it.
    fn file(path: &str, named: Option<&str>) -> Vec<Cue> { let p = std::path::Path::new(path); let all = named.map(Into::into).into_iter().chain(["srt", "vtt"].iter().map(|x| p.with_extension(x))); for f in all { if std::fs::metadata(&f).is_ok_and(|m| m.is_file() && m.len() < 8 << 20) { if let Ok(b) = std::fs::read(&f) { return read(&String::from_utf8(b).unwrap_or_else(|e| e.into_bytes().iter().map(|c| *c as char).collect())); } } } vec![] }
    /// `n` pictures at `fps`; the film is `pos` seconds in. `key`: which stretch of air this is; empty while something else shows.
    pub fn unit(&mut self, n: i64, fps: f64, key: &str, path: &str, named: Option<&str>, pos: f64) -> Vec<u8> {
        let div = if fps > 31.0 { 2 } else { 1 }; let rate = fps / div as f64; let room = (600.0 / fps).round() as usize; if n % div != 0 { return unit(NOTHING, room, false); } let i = n / div;
        if key != self.key { let was = !self.map.is_empty(); self.key = key.into(); self.map = if key.is_empty() { BTreeMap::new() } else { lay(&Self::file(path, named), rate) }; self.first = i; self.at = (pos * rate).round() as i64; self.had = was; }
        // Whatever the last film left on the screen goes first.
        let k = i - self.first; unit(if self.had && k < 2 { CLEAR } else { self.map.get(&(self.at + k)).copied().unwrap_or(NOTHING) }, room, true)
    }
}
fn odd(b: u8) -> u8 { b & 127 | if (b & 127).count_ones() % 2 == 0 { 128 } else { 0 } }
/// The piece of a picture that carries captions. `room`: how many there must be, by the picture rate.
pub fn unit(p: Pair, room: usize, send: bool) -> Vec<u8> {
    let mut d = vec![0xB5, 0, 0x31]; d.extend(b"GA94"); d.extend([3, 0x40 | room as u8, 0xFF]); for i in 0..room { d.extend(match i { 0 if send => [0xFC, odd(p[0]), odd(p[1])], 1 if send => [0xFD, 0x80, 0x80], _ => [0xF8 | 2, 0, 0] }); } d.push(0xFF);
    let mut s = vec![6, 4]; let mut n = d.len(); while n >= 255 { s.push(255); n -= 255; } s.push(n as u8); s.extend(d); s.push(0x80);
    let mut o = vec![0, 0, 0, 1]; let mut z = 0; for b in s { if z == 2 && b < 4 { o.push(3); z = 0; } o.push(b); z = if b == 0 { z + 1 } else { 0 }; } o
}
/// Put it into an encoded picture, in front of the picture itself.
pub fn into(au: &[u8], u: &[u8]) -> Vec<u8> {
    let mut i = 0; while i + 4 <= au.len() { if au[i] == 0 && au[i + 1] == 0 && au[i + 2] == 1 { if matches!(au[i + 3] & 31, 1 | 5) { let c = if i > 0 && au[i - 1] == 0 { i - 1 } else { i }; let mut o = Vec::with_capacity(au.len() + u.len()); o.extend(&au[..c]); o.extend(u); o.extend(&au[c..]); return o; } i += 3; } else { i += 1; } } au.to_vec()
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test] fn both_kinds_of_file_are_read() {
        let a = read("\u{feff}1\r\n00:00:01,500 --> 00:00:03,000\r\n<i>Hello</i> {\\an8}there\r\nyou\r\n\r\n2\r\nbroken --> 00:00:09,000\r\nno\r\n"); assert_eq!(a, [Cue { from: 1.5, to: 3.0, text: "Hello there\nyou".into() }]);
        let b = read("WEBVTT\n\nNOTE x\n\nid\n01:02.000 --> 01:04.250 line:90%\nA &amp; B\n"); assert_eq!(b, [Cue { from: 62.0, to: 64.25, text: "A & B".into() }]);
    }
    /// A small TV of our own: what is on its screen after every picture.
    fn watch(m: &BTreeMap<i64, Pair>, to: i64) -> Vec<(i64, String)> {
        let (mut hid, mut on, mut was, mut v) = (String::new(), String::new(), NOTHING, vec![(0, String::new())]);
        for i in 0..to { let p = m.get(&i).copied().unwrap_or(NOTHING); let ctl = (0x10..0x20).contains(&p[0]); if ctl && p == was { was = NOTHING; continue; } was = p; match p { LOAD | NOTHING => {} WIPE => hid.clear(), CLEAR => on.clear(), SHOW => std::mem::swap(&mut hid, &mut on), [0x11, 0x37] => hid.push('♪'), [0x17, _] => {} [a, _] if ctl && a != 0x11 => if !hid.is_empty() { hid.push('/') }, [a, b] => { hid.push(a as char); if b > 0 { hid.push(b as char); } } } if v.last().unwrap().1 != on { v.push((i, on.clone())); } } v
    }
    #[test] fn a_caption_appears_and_goes_when_it_should() {
        let c = |f, t, s: &str| Cue { from: f, to: t, text: s.into() }; let m = lay(&[c(2.0, 4.0, "Good evening."), c(4.02, 6.0, "And welcome\nto the show ♪"), c(8.0, 9.0, "It’s late")], 30.0); let v = watch(&m, 400);
        assert_eq!(v, [(0, "".into()), (60, "Good evening.".into()), (121, "And welcome/to the show ♪".into()), (180, "".into()), (240, "It's late".into()), (270, "".into())]);
    }
    #[test] fn a_crowded_film_still_makes_sense() {
        let cues: Vec<Cue> = (0..200).map(|i| Cue { from: i as f64 * 1.1 + 1.0, to: i as f64 * 1.1 + 1.9, text: format!("Line {i:03} is a rather long one that somebody\nsays without breathing at all") }).collect(); let v = watch(&lay(&cues, 30.0), 9000);
        let said: Vec<&String> = v.iter().map(|x| &x.1).filter(|s| !s.is_empty()).collect(); assert!(said.len() > 120, "{}", said.len());
        let mut last = -1; for (at, s) in v.iter().filter(|x| !x.1.is_empty()) { let i: i64 = s[5..8].parse().unwrap(); assert!(i > last); last = i; let late = *at as f64 / 30.0 - (i as f64 * 1.1 + 1.0); assert!((-0.1..2.6).contains(&late), "{s}: {late}"); assert!(s.ends_with("breathing at all")); } assert!(last > 195);
    }
    #[test] fn it_goes_in_front_of_the_picture_and_never_looks_like_a_start() {
        let u = unit([0x14, 0x20], 20, true); assert_eq!(&u[..7], &[0, 0, 0, 1, 6, 4, 71]); assert!(!u[4..].windows(3).any(|w| w[0] == 0 && w[1] == 0 && w[2] < 3)); assert_eq!(odd(0x14), 0x94); assert_eq!(odd(0), 0x80);
        let au = [0, 0, 0, 1, 9, 0xF0, 0, 0, 0, 1, 0x67, 1, 0, 0, 1, 0x65, 7]; let o = into(&au, &[42]); assert_eq!(o, [0, 0, 0, 1, 9, 0xF0, 0, 0, 0, 1, 0x67, 1, 42, 0, 0, 1, 0x65, 7]);
    }
}
