//! How long a clip takes to show its first picture. Needs a real file: PLAYOUT_CLIP=<path> cargo test --release --test open_time -- --ignored --nocapture
#![cfg(windows)]
use plajah_playout::engine::{now, Engine};
#[test] #[ignore] fn open_time() {
    let clip = std::env::var("PLAYOUT_CLIP").expect("PLAYOUT_CLIP");
    for sound in [false, true] {
        let e = Engine::new(None, 320, 180, (0, 0), 60.0).unwrap(); if sound { e.sound("file:NUL"); }
        std::thread::sleep(std::time::Duration::from_millis(1500));
        for (i, at) in [0.0, 2.0, 2699.3, 2700.0, 9001.7, 14000.0].into_iter().enumerate() {
            let id = format!("c{i}"); let t = now(); e.load(&id, &clip, false, at);
            let (mut open, mut first) = (0.0, 0.0);
            while first == 0.0 && now() - t < 10.0 { if let Some((o, p, err)) = e.with(&id, |d, _| (d.clip.info().open, d.clip.current.is_some(), d.clip.info().error)) { if let Some(x) = err { println!("error {x}"); break; } if o && open == 0.0 { open = now() - t; } if p { first = now() - t; } } std::thread::sleep(std::time::Duration::from_millis(1)); }
            println!("sound {sound} at {at:7.1}: opened {:5.0} ms, first picture {:5.0} ms", open * 1e3, first * 1e3); e.unload(&id);
        }
    }
}
