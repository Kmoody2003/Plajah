//! One thread per MIDI output: a slow synth holds up nobody else. Each message goes out at the moment its sound
//! should be heard. An output that is missing or unplugged is looked for until it is back, then brought up to date.
use crate::{engine::{Midi, Out}, ring::*, shared::*, show::Port};
use std::sync::{atomic::{AtomicBool, AtomicU8, Ordering::*}, Arc};
use windows::Win32::{Media::{Audio::*, *}, System::Threading::*};

pub fn list() -> Vec<String> { unsafe { (0..midiOutGetNumDevs()).filter_map(|i| { let mut c = MIDIOUTCAPSW::default(); (midiOutGetDevCapsW(i as usize, &mut c, std::mem::size_of::<MIDIOUTCAPSW>() as u32) == 0).then(|| { let n = c.szPname; let e = n.iter().position(|x| *x == 0).unwrap_or(n.len()); String::from_utf16_lossy(&n[..e]) }) }).collect() } }

/// 0 = not found, 1 = open, 2 = another program has it.
pub type State = Arc<AtomicU8>;
pub fn start(p: &Port, sh: &'static Shared, st: State) -> Out {
    let (tx, mut rx) = ring::<Midi>(4096); let fresh: &'static AtomicBool = Box::leak(Box::new(AtomicBool::new(false))); let (s, want) = (st, p.device.to_lowercase());
    std::thread::Builder::new().name("show-midi".into()).spawn(move || unsafe {
        crate::os::hurry(); let timer = CreateWaitableTimerExW(None, None, CREATE_WAITABLE_TIMER_HIGH_RESOLUTION, 0x1F0003).unwrap_or_default();
        let mut port: Option<HMIDIOUT> = None; let mut look = 0; let mut wait: Vec<Midi> = Vec::with_capacity(4096);
        loop {
            if port.is_none() && ticks() >= look {
                look = ticks() + 2000;
                if let Some(i) = list().iter().position(|n| n.to_lowercase().contains(&want)) {
                    let mut h = HMIDIOUT::default(); let r = midiOutOpen(&mut h, i as u32, 0, 0, CALLBACK_NULL);
                    if r == 0 { for ch in 0..16u32 { midiOutShortMsg(h, 0xB0 | ch | 123 << 8); } port = Some(h); s.store(1, Relaxed); while rx.pop().is_some() {} fresh.store(true, Release); } else { s.store(if r == MMSYSERR_ALLOCATED { 2 } else { 0 }, Relaxed); }
                } else { s.store(0, Relaxed); }
            }
            while let Some(m) = rx.pop() { if port.is_some() && wait.len() < 4096 { let i = wait.iter().rposition(|w| w.due <= m.due).map_or(0, |i| i + 1); wait.insert(i, m); } }
            let now = qpc(); let next = wait.first().map(|m| m.due - now);
            if next.is_some_and(|d| d <= 0) {
                let m = wait.remove(0); let Some(h) = port else { continue }; let r = midiOutShortMsg(h, m.b[0] as u32 | (m.b[1] as u32) << 8 | (m.b[2] as u32) << 16);
                if r != 0 { midiOutClose(h); port = None; look = ticks() + 500; wait.clear(); s.store(0, Relaxed); continue; }
                let us = ((-next.unwrap()) as i128 * 1_000_000 / freq() as i128) as u64; sh.at(MIDI_SENT).fetch_add(1, Relaxed); sh.max(MIDI_WORST, us); if us > 1000 { sh.at(MIDI_LATE).fetch_add(1, Relaxed); }
                continue;
            }
            // Asleep for at most a millisecond; the last stretch is waited out awake.
            let us = next.map_or(1000, |d| (d as i128 * 1_000_000 / freq() as i128) as i64); if us < 150 { std::hint::spin_loop(); continue; }
            let t = -((us - 100).min(1000) * 10); if timer.is_invalid() || SetWaitableTimer(timer, &t, 0, None, None, false).is_err() { std::thread::sleep(std::time::Duration::from_millis(1)); } else { WaitForSingleObject(timer, 5); }
        }
    }).expect("midi thread");
    Out { to: tx, clock: p.clock, delay: (p.delay_ms.clamp(-50.0, 200.0) / 1000.0 * freq() as f64) as i64, fresh }
}
