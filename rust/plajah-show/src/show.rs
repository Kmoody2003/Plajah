//! What a show is on disk, and a song made ready to play. Every beat, note and patch becomes a sample position
//! before the song starts; the audio thread only walks a list.
use crate::{pcm::Pcm, time::*};
use serde::Deserialize;
use std::{collections::BTreeMap, path::Path, sync::Arc};

pub const BUSES: usize = 8; pub const PORTS: usize = 16; pub const STEMS: usize = 64;
fn one() -> u8 { 1 } fn yes() -> bool { true } fn rate() -> u32 { 48_000 } fn hundred() -> u8 { 100 }

/// show.json
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Show {
    #[serde(default)] pub name: String, #[serde(default = "rate")] pub rate: u32, #[serde(default)] pub device: Device,
    /// Where each bus comes out. Channels count from 1. One channel = mono.
    pub buses: Vec<Bus>, #[serde(default)] pub midi: Vec<Port>, pub songs: Vec<String>,
    /// Web pages, besides our own, that may control the show.
    #[serde(default)] pub origins: Vec<String>,
}
#[derive(Clone, Default, Deserialize)]
pub struct Device { /// "asio", "wasapi" (Windows sound) or "none".
    #[serde(default)] pub kind: String, #[serde(default)] pub name: String, #[serde(default)] pub buffer: u32 }
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Bus { pub name: String, pub out: Vec<usize>, #[serde(default)] pub gain_db: f32 }
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Port { pub name: String, /// Part of the name Windows gives the MIDI output.
    pub device: String, #[serde(default)] pub clock: bool, /// Positive = later, for synths that answer faster than the audio does.
    #[serde(default)] pub delay_ms: f64 }

/// One song file. `bpm`, `tempoMap` and `meter` are the fields of a Chora project.
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Song {
    pub title: String, pub bpm: f64, #[serde(default)] pub tempo_map: Vec<TempoPoint>, #[serde(default)] pub meter: Vec<MeterChange>,
    #[serde(default = "one")] pub count_in_bars: u8, pub sections: Vec<SectionSpec>, #[serde(default)] pub stems: Vec<StemSpec>,
    /// Spoken names: section name -> WAV.
    #[serde(default)] pub cues: BTreeMap<String, String>, #[serde(default)] pub notes: Vec<NotesSpec>, #[serde(default = "yes")] pub click: bool,
    /// Go straight into the next song.
    #[serde(default)] pub segue: bool,
}
#[derive(Clone, Deserialize)]
pub struct SectionSpec { pub name: String, pub bars: u32, #[serde(default)] pub patches: Vec<PatchSpec> }
#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StemSpec { pub name: String, pub file: String, pub bus: String, #[serde(default)] pub gain_db: f32, /// Beat the file starts on.
    #[serde(default)] pub beat: f64 }
#[derive(Clone, Deserialize)]
pub struct PatchSpec { pub port: String, #[serde(default = "one")] pub channel: u8, pub bank: Option<u16>, /// 1 to 128, as on the synth.
    pub program: Option<u8>, #[serde(default)] pub cc: BTreeMap<u8, u8> }
#[derive(Clone, Deserialize)]
pub struct NotesSpec { pub port: String, #[serde(default = "one")] pub channel: u8, pub notes: Vec<Note> }
#[derive(Clone, Deserialize)]
pub struct Note { pub beat: f64, pub len: f64, pub key: u8, #[serde(default = "hundred")] pub vel: u8 }

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum What { Off { port: u8, ch: u8, key: u8 }, Clock, On { port: u8, ch: u8, key: u8, vel: u8 }, /// 2 = first of the bar.
    Click(u8) }
#[derive(Clone, Copy, Debug)]
pub struct Event { pub at: u64, pub what: What }
pub struct Section { pub name: String, pub start: u64, pub end: u64, pub bar: usize, pub cue: Option<usize>, /// Every synth's patch in this section, wherever in the song it was set: (port, channel, patch).
    pub patches: Vec<(u8, u8, u16)> }
pub struct Stem { pub name: String, pub pcm: Pcm, pub bus: usize, pub gain: f32, pub at: i64 }
pub struct Meta { pub title: String, pub tempo: Tempo, pub bars: Vec<Bar>, pub lines: Vec<u64>, pub sections: Vec<(String, u32)>, pub stems: Vec<(String, String)>, pub notes: Vec<String>, pub bytes: usize }
pub struct Loaded { pub index: u32, pub meta: Arc<Meta>, pub sections: Vec<Section>, pub events: Vec<Event>, pub stems: Vec<Stem>, pub cues: Vec<Pcm>, pub patches: Vec<Vec<[u8; 3]>>, /// Bar lines, the last one being the end.
    pub lines: Vec<u64>, pub count: Vec<(u32, u32, u64)>, pub count_bars: u32, pub segue: bool, pub click: bool, /// When the last stem has rung out.
    pub ring: u64 }
pub fn db(x: f32) -> f32 { 10f32.powf(x / 20.0) }

impl Show {
    pub fn read(dir: &Path) -> Result<Self, String> {
        let s: Self = json(&dir.join("show.json"))?;
        if s.buses.is_empty() || s.buses.len() > BUSES { return Err(format!("show.json: between 1 and {BUSES} buses")); }
        if s.midi.len() > PORTS { return Err(format!("show.json: at most {PORTS} MIDI outputs")); }
        if s.buses.iter().any(|b| b.out.is_empty() || b.out.len() > 2 || b.out.contains(&0)) { return Err("show.json: each bus goes to one or two outputs, counted from 1".into()); }
        if s.songs.is_empty() { return Err("show.json: no songs".into()); }
        Ok(s)
    }
    fn port(&self, name: &str) -> Result<u8, String> { self.midi.iter().position(|p| p.name == name).map(|i| i as u8).ok_or(format!("no MIDI output called \"{name}\" in show.json")) }

    pub fn load(&self, dir: &Path, index: usize, rate: u32) -> Result<Box<Loaded>, String> {
        let name = self.songs.get(index).ok_or("no such song")?; let song: Song = json(&dir.join(name))?;
        let mut trouble = vec![];
        let stems = song.stems.iter().take(STEMS).filter_map(|s| {
            let bus = self.buses.iter().position(|b| b.name == s.bus);
            if bus.is_none() { trouble.push(format!("{}: there is no bus called \"{}\"", s.name, s.bus)); }
            // One broken stem must not take the song away from the rest of the band.
            match Pcm::load(&dir.join(&s.file), &dir.join("cache"), rate) { Ok(pcm) => Some((s.name.clone(), pcm, bus?, db(s.gain_db), s.beat)), Err(e) => { trouble.push(e); None } }
        }).collect::<Vec<_>>();
        if song.stems.len() > STEMS { trouble.push(format!("only the first {STEMS} stems play")); }
        let mut cues = vec![];
        for (n, f) in &song.cues { match Pcm::load(&dir.join(f), &dir.join("cache"), rate) { Ok(p) => cues.push((n.clone(), p)), Err(e) => trouble.push(e) } }
        self.build(song, index as u32, rate, stems, cues, trouble).map_err(|e| format!("{name}: {e}"))
    }

    pub fn build(&self, song: Song, index: u32, rate: u32, stems: Vec<(String, Pcm, usize, f32, f64)>, cues: Vec<(String, Pcm)>, mut trouble: Vec<String>) -> Result<Box<Loaded>, String> {
        if song.sections.is_empty() || song.sections.iter().any(|s| s.bars == 0) { return Err("a song needs sections of at least one bar".into()); }
        let total: usize = song.sections.iter().map(|s| s.bars as usize).sum(); if total > 20_000 { return Err("the song is too long".into()); }
        let tempo = Tempo::new(song.bpm, &song.tempo_map); let bar = bars(&song.meter, total); let end = bar[total].beat;
        let at = |beat: f64| (tempo.sec(beat) * rate as f64).round() as i64; let lines: Vec<u64> = bar.iter().map(|b| at(b.beat) as u64).collect();

        let mut events = vec![];
        for b in &bar[..total] { for u in 0..b.num {
            let three = b.den == 8 && b.num % 3 == 0 && b.num > 3;
            events.push(Event { at: at(b.beat + u as f64 * 4.0 / b.den as f64) as u64, what: What::Click(if u == 0 { 2 } else if three && u % 3 != 0 { 0 } else { 1 }) });
        } }
        for k in 0..(end * 24.0).round() as u64 { events.push(Event { at: at(k as f64 / 24.0) as u64, what: What::Clock }); }
        for t in &song.notes { let (port, ch) = (self.port(&t.port)?, (t.channel.clamp(1, 16)) - 1); for n in &t.notes {
            if !(n.beat >= 0.0 && n.beat < end && n.len > 0.0) { continue; }
            let (a, key) = (at(n.beat) as u64, n.key & 127);
            events.push(Event { at: a, what: What::On { port, ch, key, vel: n.vel.clamp(1, 127) } });
            events.push(Event { at: (at((n.beat + n.len).min(end)) as u64).max(a + 1), what: What::Off { port, ch, key } });
        } }
        // Together on one sample: notes end, then the clock ticks, then notes begin.
        events.sort_by_key(|e| (e.at, match e.what { What::Off { .. } => 0, What::Clock => 1, What::On { .. } => 2, What::Click(_) => 3 }));

        let (mut patches, mut now, mut sections, mut b) = (vec![], BTreeMap::<(u8, u8), u16>::new(), vec![], 0usize);
        for s in &song.sections {
            for p in &s.patches {
                let (port, ch) = (self.port(&p.port)?, p.channel.clamp(1, 16) - 1); let mut m = vec![];
                if let Some(k) = p.bank { m.push([0xB0 | ch, 0, (k >> 7) as u8 & 127]); m.push([0xB0 | ch, 32, k as u8 & 127]); }
                if let Some(k) = p.program { m.push([0xC0 | ch, k.clamp(1, 128) - 1, 0]); }
                for (&c, &v) in &p.cc { m.push([0xB0 | ch, c & 127, v & 127]); }
                now.insert((port, ch), patches.len() as u16); patches.push(m);
            }
            let cue = cues.iter().position(|c| c.0.eq_ignore_ascii_case(&s.name));
            sections.push(Section { name: s.name.clone(), start: lines[b], end: lines[b + s.bars as usize], bar: b, cue, patches: now.iter().map(|(k, &p)| (k.0, k.1, p)).collect() });
            b += s.bars as usize;
        }
        let stems: Vec<Stem> = stems.into_iter().map(|(name, pcm, bus, gain, beat)| Stem { name, pcm, bus, gain, at: at(beat) }).collect();
        if stems.iter().any(|s| !s.pcm.pinned) { trouble.push("Windows would not keep every stem in memory; close other programs".into()); }
        let len = lines[total]; let ring = stems.iter().map(|s| (s.at + s.pcm.frames as i64).max(0) as u64).max().unwrap_or(0).max(len);
        let bytes = stems.iter().map(|s| s.pcm.bytes()).sum();
        // One count at a section's first bar: (counts in a bar, bars, frames per count).
        let count = sections.iter().map(|s: &Section| { let m = bar[s.bar]; (m.num, m.den, (240.0 / m.den as f64 / tempo.bpm(m.beat) * rate as f64).round() as u64) }).collect();
        let meta = Arc::new(Meta { title: song.title, sections: song.sections.iter().map(|s| (s.name.clone(), s.bars)).collect(), stems: stems.iter().map(|s| (s.name.clone(), self.buses[s.bus].name.clone())).collect(), tempo, bars: bar, lines: lines.clone(), notes: trouble, bytes });
        Ok(Box::new(Loaded { index, meta, sections, events, stems, cues: cues.into_iter().map(|c| c.1).collect(), patches, lines, count, count_bars: song.count_in_bars.min(4) as u32, segue: song.segue, click: song.click, ring }))
    }
}
pub fn json<T: serde::de::DeserializeOwned>(p: &Path) -> Result<T, String> {
    let b = std::fs::read(p).map_err(|e| format!("{}: {e}", p.display()))?;
    serde_json::from_slice(b.strip_prefix(b"\xEF\xBB\xBF").unwrap_or(&b)).map_err(|e| format!("{}: {e}", p.display()))
}
